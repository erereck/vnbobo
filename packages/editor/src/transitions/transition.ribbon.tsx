/**
 * Controles da aba TRANSIÇÕES (dono: E10 — docs/EDITOR.md §3.2, §10; IDs planejados de
 * `ribbon/controls.ts`), nos slides SELECIONADOS (uma entrada):
 *
 * - **Transição para este Slide** (galeria): Nenhuma, Cortar, Esmaecer, Transformar, Empurrar, Revelar,
 *   Dividir, Cobrir, Descobrir, Zoom, Dissolver, Círculo, Flash; a exótica importada aparece como
 *   "Outra (…) — aproximada por Esmaecer";
 * - **Opções de Efeito** (direção, através do preto, Transformar por objeto/palavra/caractere);
 * - **Duração** — mostra `transitionDurationMs(t)` (a que o jogo usa) e editar grava `explicit`;
 * - **Avançar Slide**: "Ao tocar em qualquer lugar" (`tapAnywhere`; ligar num slide com objetos que
 *   têm clique PERGUNTA se continuam recebendo o toque — `advance.overlay.tsx`) e "Após" (mm:ss,00).
 */
import { Button, Checkbox, makeStyles, tokens, Tooltip } from '@fluentui/react-components';
import { OptionsRegular } from '@fluentui/react-icons/svg/options';
import { SlideTransitionRegular } from '@fluentui/react-icons/svg/slide-transition';
import { transitionDurationMs, type SlideId, type Transition, type TransitionType } from '@vnbobo/format';
import { useEditor } from '../app/env.tsx';
import type { EditorEnv } from '../app/env.tsx';
import { clickableWithoutUi, setAdvance, setTransition } from '../doc/commands/transition.ts';
import type { EditorDoc } from '../doc/model.ts';
import { viewSlide } from '../doc/slide-view.ts';
import { DropButton, keepFocus, MenuOption, MenuTitle, PendingInput } from '../panes/format/ui.tsx';
import type { RibbonControlDef, RibbonControlProps } from '../ribbon/controls.ts';
import { currentOption, transitionKind, transitionLabel, TRANSITION_KINDS } from './catalog.ts';
import { askTapAnywhere } from './view.ts';
import { formatClock, formatSeconds, parseClock, parseSeconds } from './time.ts';

const useStyles = makeStyles({
  grid: { display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: '2px', padding: '3px', width: '360px' },
  cell: {
    flexDirection: 'column',
    height: '54px',
    minWidth: '0',
    padding: '2px',
    fontSize: tokens.fontSizeBase200,
    fontWeight: tokens.fontWeightRegular,
    lineHeight: '13px',
  },
  on: { backgroundColor: tokens.colorBrandBackground2, outline: `1px solid ${tokens.colorBrandStroke1}` },
  note: {
    fontSize: tokens.fontSizeBase200,
    color: tokens.colorNeutralForeground3,
    padding: '4px 6px',
    maxWidth: '340px',
  },
  row: { display: 'flex', alignItems: 'center', gap: '4px', fontSize: tokens.fontSizeBase200, height: '24px' },
  check: { height: '22px', fontSize: tokens.fontSizeBase200, '& label': { padding: '0 4px' } },
});

/** Slides que a faixa atinge: os selecionados nas miniaturas (ou o atual). */
export function targetSlides(env: EditorEnv): SlideId[] {
  const s = env.store.getState();
  if (s.selection.slides.length) return [...s.selection.slides];
  return s.selection.slide ? [s.selection.slide] : [];
}

/** Os slides (carregados) e as transições deles. */
function useTargets(env: EditorEnv): {
  doc: EditorDoc | null;
  slides: SlideId[];
  transitions: (Transition | undefined)[];
} {
  const doc = useEditor((s) => s.doc);
  useEditor((s) => s.selection);
  const slides = doc ? targetSlides(env).filter((id) => !!doc.slides[id]) : [];
  return { doc, slides, transitions: slides.map((id) => viewSlide(doc, id)?.transition) };
}

function GalleryControl({ env, size, iconOnly }: RibbonControlProps) {
  const styles = useStyles();
  const { slides, transitions } = useTargets(env);
  const first = transitions[0];
  const mixed = transitions.some((t) => (t?.type ?? 'none') !== (first?.type ?? 'none'));
  const cur: TransitionType | 'none' = first?.type ?? 'none';
  return (
    <DropButton
      id="transition.gallery"
      label="Transições"
      tip={`Transição para este slide: ${mixed ? 'várias' : transitionLabel(first)}.`}
      icon={SlideTransitionRegular}
      size={size}
      iconOnly={iconOnly}
      disabled={!slides.length}
      content={(close) => (
        <div>
          <MenuTitle>Transição para este Slide</MenuTitle>
          <div className={styles.grid}>
            {TRANSITION_KINDS.map((k) => (
              <Tooltip key={k.type} content={k.tip ?? k.label} relationship="description" withArrow>
                <Button
                  {...keepFocus}
                  appearance="subtle"
                  className={`${styles.cell} ${!mixed && cur === k.type ? styles.on : ''}`}
                  aria-pressed={!mixed && cur === k.type}
                  data-transition={k.type}
                  icon={<SlideTransitionRegular />}
                  onClick={() => {
                    close();
                    env.store.getState().dispatch(setTransition, { slides: targetSlides(env), type: k.type });
                  }}
                >
                  {k.label}
                </Button>
              </Tooltip>
            ))}
          </div>
          {cur === 'other' && !mixed ? (
            <div className={styles.note}>
              Este slide usa "{transitionLabel(first)}" do PowerPoint: o jogo mostra Esmaecer no lugar. Escolha uma da
              galeria para trocar.
            </div>
          ) : null}
        </div>
      )}
    />
  );
}

function OptionsControl({ env, size, iconOnly }: RibbonControlProps) {
  const { slides, transitions } = useTargets(env);
  const first = transitions[0];
  const kind = first ? transitionKind(first.type) : null;
  const same = transitions.every((t) => t?.type === first?.type);
  const opts = same && kind ? kind.options : [];
  const cur = currentOption(first);
  return (
    <DropButton
      id="transition.effectOptions"
      label="Opções de Efeito"
      tip="Direção, através do preto, Transformar por objeto/palavra/caractere."
      icon={OptionsRegular}
      size={size}
      iconOnly={iconOnly}
      disabled={!slides.length || !opts.length}
      content={(close) => (
        <div>
          <MenuTitle>{kind?.label ?? ''}</MenuTitle>
          {opts.map((o) => (
            <MenuOption
              key={o.id}
              checked={cur === o.id}
              testid={`option-${o.id}`}
              onClick={() => {
                close();
                env.store.getState().dispatch(setTransition, { slides: targetSlides(env), ...o.set });
              }}
            >
              {o.label}
            </MenuOption>
          ))}
        </div>
      )}
    />
  );
}

function DurationControl({ env }: RibbonControlProps) {
  const styles = useStyles();
  const { slides, transitions } = useTargets(env);
  const ms = transitions.map((t) => (t ? transitionDurationMs(t) : null));
  const cur = ms.length && ms.every((v) => v === ms[0]) ? ms[0] : null;
  const enabled = slides.length > 0 && transitions.some((t) => t && !transitionKind(t.type)?.noDuration);
  return (
    <Tooltip content="Duração da transição em segundos (a que o jogo usa)." relationship="description" withArrow>
      <span className={styles.row} data-control="transition.duration">
        <span>Duração:</span>
        <PendingInput
          env={env}
          label="Duração da transição (segundos)"
          fieldKey="transition.duration"
          shown={cur === null || cur === undefined ? '' : formatSeconds(cur)}
          parse={(t) => parseSeconds(t)}
          disabled={!enabled}
          width={64}
          onCommit={(value, coalesceKey) =>
            env.store.getState().dispatch(setTransition, { slides: targetSlides(env), ms: value }, { coalesceKey })
          }
        />
      </span>
    </Tooltip>
  );
}

/** "Ao tocar em qualquer lugar": ligar com objetos de clique pergunta antes (§11.4 regra 2). */
export function setTapAnywhere(env: EditorEnv, on: boolean): void {
  const st = env.store.getState();
  const slides = targetSlides(env);
  if (!st.doc || !slides.length) return;
  if (on) {
    const doc = st.doc;
    const objects = slides.flatMap((id) =>
      viewSlide(doc, id)?.advance.tapAnywhere ? [] : clickableWithoutUi(doc, id).map((o) => ({ slide: id, ...o })),
    );
    if (objects.length) {
      askTapAnywhere(env, { slides, objects });
      return;
    }
  }
  st.dispatch(setAdvance, { slides, tapAnywhere: on });
}

function OnTapControl({ env }: RibbonControlProps) {
  const styles = useStyles();
  const { doc, slides } = useTargets(env);
  const values = slides.map((id) => !!viewSlide(doc, id)?.advance.tapAnywhere);
  const all = values.length > 0 && values.every(Boolean);
  const some = values.some(Boolean);
  return (
    <Tooltip
      content="Slide de fala: tocar em qualquer lugar (ou Enter/Espaço) completa a fala e avança. Só os objetos com 'Recebe Toque' recebem o clique."
      relationship="description"
      withArrow
    >
      <Checkbox
        className={styles.check}
        data-control="advance.onTap"
        disabled={!slides.length}
        checked={all ? true : some ? 'mixed' : false}
        label="Ao tocar em qualquer lugar"
        onChange={(_, d) => setTapAnywhere(env, d.checked === true)}
      />
    </Tooltip>
  );
}

/**
 * W19 (PPTX-08): "Ao clicar com o mouse" (`advance.onClick` — o "Ao Clicar com o Mouse" do PowerPoint). Fora do
 * quiosque (jogo importado de uma apresentação comum) tocar no fundo do slide avança; antes o editor não mostrava nem
 * deixava tirar — um menu importado avançava ao tocar fora dos botões com a interface dizendo o contrário. No quiosque
 * (o padrão) o clique solto não avança: a caixa fica desligada, com o motivo.
 */
function OnClickControl({ env }: RibbonControlProps) {
  const styles = useStyles();
  const { doc, slides } = useTargets(env);
  const kiosk = doc?.project.player.kiosk !== false;
  const values = slides.map((id) => !kiosk && !!viewSlide(doc, id)?.advance.onClick);
  const all = values.length > 0 && values.every(Boolean);
  const some = values.some(Boolean);
  return (
    <Tooltip
      content={
        kiosk
          ? 'Modo quiosque (o padrão dos jogos): o clique solto no slide não avança — use "Ao tocar em qualquer lugar", "Após" ou botões.'
          : 'Como no PowerPoint: tocar/clicar no fundo do slide (fora dos botões) avança. Desligue num menu para o toque fora dos botões não avançar.'
      }
      relationship="description"
      withArrow
    >
      <Checkbox
        className={styles.check}
        data-control="advance.onClick"
        disabled={!slides.length || kiosk}
        checked={all ? true : some ? 'mixed' : false}
        label="Ao clicar com o mouse"
        onChange={(_, d) =>
          env.store.getState().dispatch(setAdvance, { slides: targetSlides(env), onClick: d.checked === true })
        }
      />
    </Tooltip>
  );
}

function AfterControl({ env }: RibbonControlProps) {
  const styles = useStyles();
  const { doc, slides } = useTargets(env);
  const values = slides.map((id) => viewSlide(doc, id)?.advance.afterMs);
  const on = values.length > 0 && values.every((v) => v !== undefined);
  const cur = values.length && values.every((v) => v === values[0]) ? values[0] : undefined;
  return (
    <span className={styles.row} data-control="advance.after">
      <Tooltip
        content="Avança sozinho depois deste tempo (mm:ss,00), contado do fim da transição."
        relationship="description"
        withArrow
      >
        <Checkbox
          className={styles.check}
          disabled={!slides.length}
          checked={on ? true : values.some((v) => v !== undefined) ? 'mixed' : false}
          label="Após:"
          onChange={(_, d) =>
            env.store
              .getState()
              .dispatch(setAdvance, { slides: targetSlides(env), afterMs: d.checked === true ? (cur ?? 0) : null })
          }
        />
      </Tooltip>
      <PendingInput
        env={env}
        label="Avançar após (mm:ss,00)"
        fieldKey="advance.after"
        shown={cur === undefined ? (on ? '' : formatClock(0)) : formatClock(cur)}
        parse={(t) => parseClock(t)}
        disabled={!slides.length}
        width={78}
        onCommit={(ms, coalesceKey) =>
          env.store.getState().dispatch(setAdvance, { slides: targetSlides(env), afterMs: ms }, { coalesceKey })
        }
      />
    </span>
  );
}

export const RIBBON_CONTROLS: readonly RibbonControlDef[] = [
  {
    id: 'transition.gallery',
    label: 'Transições',
    kind: 'gallery',
    tip: 'Transição para este slide.',
    icon: SlideTransitionRegular,
    component: GalleryControl,
  },
  {
    id: 'transition.effectOptions',
    label: 'Opções de Efeito',
    kind: 'menu',
    icon: OptionsRegular,
    component: OptionsControl,
  },
  { id: 'transition.duration', label: 'Duração', kind: 'spin', width: 128, component: DurationControl },
  { id: 'advance.onTap', label: 'Ao tocar em qualquer lugar', kind: 'check', width: 190, component: OnTapControl },
  { id: 'advance.onClick', label: 'Ao clicar com o mouse', kind: 'check', width: 170, component: OnClickControl },
  { id: 'advance.after', label: 'Após', kind: 'spin', width: 160, component: AfterControl },
];
