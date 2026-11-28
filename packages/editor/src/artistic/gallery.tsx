/**
 * GALERIA dos Efeitos Artísticos (docs/EFEITOS_ARTISTICOS.md §3): as miniaturas mostram a IMAGEM SELECIONADA com cada
 * efeito (sem seleção, o fundo de imagem do slide; sem nada com imagem, uma AMOSTRA sintética), por categoria, na
 * ordem do registro (as 22 do PowerPoint primeiro). As miniaturas são assadas numa cópia pequena NO WORKER
 * (`fx-queue.ts`), as que estão À VISTA primeiro (`IntersectionObserver`); passar o mouse = prévia no palco (fora do
 * Desfazer, `stage-preview.ts`); clicar = UMA entrada ("Efeito Artístico: Lápis"). Efeito ainda sem kernel = selo
 * "em breve" (a imagem fica igual até a família entregar). Toque: cada quadro tem ≥ 44 px.
 */
import { Button, makeStyles, mergeClasses, tokens, Tooltip } from '@fluentui/react-components';
import { ARTISTIC_CATEGORIES, ARTISTIC_EFFECTS, type ArtisticEffectDef } from '@vnbobo/assets/effects';
import type { ArtisticEffectId, ColorOp } from '@vnbobo/format';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { EditorEnv } from '../app/env.tsx';
import { useEditor } from '../app/env.tsx';
import { keepFocus } from '../panes/format/ui.tsx';
import { applyArtisticChange, artisticExt, currentTargets } from './apply.ts';
import { FX_QUEUE, fxQueue, type FxSource } from './fx-queue.ts';
import { activeIndex, artisticOf, chooseEffect, commonList, type ArtTarget } from './model.ts';
import { endPreview, hoverPreview, sourceFor } from './stage-preview.ts';

const useStyles = makeStyles({
  root: {
    display: 'flex',
    flexDirection: 'column',
    width: 'min(612px, calc(100vw - 32px))',
    maxHeight: 'min(70vh, 560px)',
    overflowY: 'auto',
    overscrollBehavior: 'contain',
  },
  compact: { width: 'min(420px, calc(100vw - 32px))', maxHeight: 'min(60vh, 440px)' },
  note: {
    fontSize: tokens.fontSizeBase200,
    color: tokens.colorNeutralForeground3,
    padding: '4px 6px',
  },
  title: {
    position: 'sticky',
    top: 0,
    zIndex: 1,
    fontSize: tokens.fontSizeBase200,
    fontWeight: tokens.fontWeightSemibold,
    color: tokens.colorNeutralForeground2,
    padding: '6px 6px 4px',
    backgroundColor: tokens.colorNeutralBackground2,
  },
  grid: {
    display: 'grid',
    gridTemplateColumns: 'repeat(auto-fill, minmax(92px, 1fr))',
    gap: '4px',
    padding: '4px',
  },
  gridCompact: { gridTemplateColumns: 'repeat(auto-fill, minmax(78px, 1fr))' },
  tile: {
    position: 'relative',
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'stretch',
    justifyContent: 'flex-start',
    minWidth: '0',
    minHeight: '44px',
    padding: '3px',
    gap: '2px',
    fontSize: tokens.fontSizeBase100,
    fontWeight: tokens.fontWeightRegular,
    lineHeight: '12px',
    textAlign: 'center',
  },
  on: { backgroundColor: tokens.colorBrandBackground2, outline: `2px solid ${tokens.colorBrandStroke1}` },
  pic: {
    width: '100%',
    aspectRatio: '4 / 3',
    objectFit: 'contain',
    backgroundColor: tokens.colorNeutralBackground3,
    backgroundImage:
      'linear-gradient(45deg, #0001 25%, transparent 25%, transparent 75%, #0001 75%), linear-gradient(45deg, #0001 25%, transparent 25%, transparent 75%, #0001 75%)',
    backgroundSize: '10px 10px',
    backgroundPosition: '0 0, 5px 5px',
    borderRadius: '2px',
    display: 'block',
  },
  wait: { opacity: 0.35 },
  label: {
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    display: '-webkit-box',
    WebkitLineClamp: 2,
    WebkitBoxOrient: 'vertical',
  },
  soon: {
    position: 'absolute',
    top: '4px',
    right: '4px',
    fontSize: '9px',
    lineHeight: '12px',
    padding: '0 3px',
    borderRadius: '3px',
    backgroundColor: tokens.colorNeutralBackgroundInverted,
    color: tokens.colorNeutralForegroundInverted,
  },
  pp: {
    position: 'absolute',
    top: '4px',
    left: '4px',
    fontSize: '9px',
    lineHeight: '12px',
    padding: '0 3px',
    borderRadius: '3px',
    backgroundColor: tokens.colorNeutralBackground1,
    color: tokens.colorNeutralForeground2,
    border: `1px solid ${tokens.colorNeutralStroke1}`,
  },
});

/** Estado da aba (alvos, lista comum, camada ativa) — re-renderiza com o documento, a seleção e a visão. */
export function useArtisticState(env: EditorEnv, opts: { background?: boolean } = {}) {
  const doc = useEditor((s) => s.doc);
  const selection = useEditor((s) => s.selection);
  const ext = useEditor((s) => artisticExt(s.view));
  return useMemo(() => {
    void doc;
    void selection;
    const targets = currentTargets(env, opts);
    const list = targets.length ? commonList(targets) : [];
    const plain = list === 'mixed' ? [] : list;
    const index = list === 'mixed' ? -1 : activeIndex(plain, ext.layer);
    return { targets, list, index, active: index >= 0 ? plain[index] : undefined, ext };
  }, [doc, selection, ext, env, opts.background]);
}

/** A fonte das miniaturas: o 1º alvo, ou a amostra. */
export function thumbSource(env: EditorEnv, targets: readonly ArtTarget[]): FxSource {
  const t = targets[0];
  if (t) return sourceFor(env, t.ref, FX_QUEUE.thumbPixels);
  return { token: `sample|${FX_QUEUE.thumbPixels}`, baseOps: [], maxPixels: FX_QUEUE.thumbPixels };
}

/** Uma miniatura assada no Worker (à vista = prioridade maior). */
function Thumb({
  source,
  ops,
  visible,
  alt,
}: {
  source: FxSource;
  ops: readonly ColorOp[];
  visible: boolean;
  alt: string;
}) {
  const styles = useStyles();
  const [url, setUrl] = useState<string | null>(() => fxQueue().cached(source, ops)?.url ?? null);
  const key = `${source.token}#${JSON.stringify(ops)}`;
  useEffect(() => {
    const hit = fxQueue().cached(source, ops);
    if (hit) {
      setUrl(hit.url);
      return;
    }
    setUrl(null);
    const r = fxQueue().render(source, ops, visible ? 1 : 2);
    let live = true;
    void r.promise.then((x) => {
      if (live && x) setUrl(x.url);
    });
    return () => {
      live = false;
      r.cancel();
    };
    // `visible` muda a prioridade (efeito abaixo), não pede de novo
  }, [key]);
  useEffect(() => {
    if (visible) fxQueue().reprioritize(source, ops, 1);
  }, [visible, key]);
  return url ? (
    <img className={styles.pic} src={url} alt={alt} draggable={false} data-fx-thumb="ready" />
  ) : (
    <span className={mergeClasses(styles.pic, styles.wait)} aria-hidden="true" data-fx-thumb="wait" />
  );
}

/** Quadros que estão À VISTA dentro da galeria (rolagem). */
function useVisible(root: React.RefObject<HTMLElement | null>): ReadonlySet<string> {
  const [visible, setVisible] = useState<ReadonlySet<string>>(new Set());
  useEffect(() => {
    const el = root.current;
    if (!el || typeof IntersectionObserver !== 'function') {
      setVisible(new Set(['*']));
      return;
    }
    const io = new IntersectionObserver(
      (entries) => {
        setVisible((prev) => {
          const next = new Set(prev);
          for (const e of entries) {
            const id = (e.target as HTMLElement).dataset.effect ?? '';
            if (e.isIntersecting) next.add(id);
            else next.delete(id);
          }
          return next;
        });
      },
      { root: el, rootMargin: '40px' },
    );
    for (const t of Array.from(el.querySelectorAll('[data-effect]'))) io.observe(t);
    return () => io.disconnect();
  }, [root]);
  return visible;
}

export const NONE_EFFECT = 'none';

/** O foco veio do teclado (`:focus-visible`)? */
function focusVisible(el: Element): boolean {
  try {
    return el.matches(':focus-visible');
  } catch {
    return false;
  }
}

/** Rótulo do Desfazer de uma escolha. */
export const effectUndoLabel = (def: ArtisticEffectDef | null): string =>
  def ? `Efeito Artístico: ${def.label}` : 'Efeito Artístico: Nenhum';

/** Aplica a escolha da galeria (ou da Pesquisar comandos) aos alvos de agora. */
export function pickEffect(env: EditorEnv, effect: ArtisticEffectId | null): boolean {
  const ext = artisticExt(env.store.getState().view);
  const def = effect ? (ARTISTIC_EFFECTS.find((d) => d.id === effect) ?? null) : null;
  return applyArtisticChange(
    env,
    (list) => chooseEffect(list, effect, { layer: ext.layer, stack: ext.stack }),
    effectUndoLabel(def),
  );
}

export function ArtisticGallery({
  env,
  compact = false,
  onPicked,
  background = false,
}: {
  env: EditorEnv;
  compact?: boolean;
  /** Depois de escolher (fecha o menu). */
  onPicked?: () => void;
  /** Só o fundo do slide (Formatar Plano de Fundo). */
  background?: boolean;
}) {
  const styles = useStyles();
  const state = useArtisticState(env, { background });
  const root = useRef<HTMLDivElement>(null);
  const visible = useVisible(root);
  const source = thumbSource(env, state.targets);
  const current = state.list === 'mixed' ? undefined : state.active?.effect;
  const anyVisible = visible.has('*');
  useEffect(() => () => endPreview(), []);

  const hover = (effect: ArtisticEffectId | null): void => {
    if (!state.targets.length) return;
    void hoverPreview(env, state.targets, (t: ArtTarget) =>
      chooseEffect(artisticOf(t.ref.colorOps), effect, { layer: state.ext.layer, stack: state.ext.stack }),
    );
  };
  const pick = (effect: ArtisticEffectId | null): void => {
    endPreview();
    onPicked?.();
    if (background) {
      const def = effect ? (ARTISTIC_EFFECTS.find((d) => d.id === effect) ?? null) : null;
      applyArtisticChange(env, (list) => chooseEffect(list, effect, state.ext), effectUndoLabel(def), {
        targets: state.targets,
      });
    } else pickEffect(env, effect);
  };

  const tile = (def: ArtisticEffectDef | null) => {
    const id = def?.id ?? NONE_EFFECT;
    const on = def ? current === def.id : state.list !== 'mixed' && !state.list.length;
    const ops: ColorOp[] = def ? [{ op: 'artistic', effect: def.id }] : [];
    const tip = def
      ? `${def.label} — ${def.look}${def.powerpoint ? ` (${def.powerpoint})` : ''}${def.pending ? ' · em breve: por enquanto a imagem fica igual' : ''}`
      : 'Nenhum efeito artístico';
    return (
      <Tooltip key={id} content={tip} relationship="description" withArrow>
        <Button
          {...keepFocus}
          appearance="subtle"
          className={mergeClasses(styles.tile, on && styles.on)}
          aria-pressed={on}
          aria-label={def ? def.label : 'Nenhum'}
          data-effect={id}
          disabled={!state.targets.length}
          onMouseEnter={() => hover(def?.id ?? null)}
          onMouseLeave={() => endPreview()}
          // só o foco do TECLADO (o painel foca o 1º quadro ao abrir: isso não é escolher "Nenhum")
          onFocus={(e) => {
            if (focusVisible(e.currentTarget)) hover(def?.id ?? null);
          }}
          onBlur={() => endPreview()}
          onClick={() => pick(def?.id ?? null)}
        >
          <Thumb source={source} ops={ops} visible={anyVisible || visible.has(id)} alt="" />
          <span className={styles.label}>{def ? def.label : 'Nenhum'}</span>
          {def?.pending ? <span className={styles.soon}>em breve</span> : null}
          {def?.powerpoint ? (
            <span className={styles.pp} title="Também no PowerPoint">
              P
            </span>
          ) : null}
        </Button>
      </Tooltip>
    );
  };

  const t0 = state.targets[0];
  const note = !state.targets.length
    ? 'Selecione uma imagem (ou uma forma com imagem) — sem seleção, vale o plano de fundo de imagem do slide. As miniaturas mostram uma amostra.'
    : t0?.kind === 'background'
      ? 'Plano de fundo do slide.'
      : state.targets.length > 1
        ? `${state.targets.length} imagens selecionadas: o efeito vai para todas (uma entrada no Desfazer).`
        : null;

  return (
    <div
      ref={root}
      className={mergeClasses(styles.root, compact && styles.compact)}
      data-artistic-gallery={compact ? 'compact' : 'full'}
      onMouseLeave={() => endPreview()}
    >
      {note ? <div className={styles.note}>{note}</div> : null}
      {state.ext.stack ? (
        <div className={styles.note}>Empilhar ligado: o efeito escolhido entra como camada nova (até 3).</div>
      ) : null}
      <div className={mergeClasses(styles.grid, compact && styles.gridCompact)}>{tile(null)}</div>
      {ARTISTIC_CATEGORIES.map((c) => {
        const defs = ARTISTIC_EFFECTS.filter((d) => d.category === c.id);
        if (!defs.length) return null;
        return (
          <section key={c.id} aria-label={c.label} data-category={c.id}>
            <div className={styles.title}>{c.label}</div>
            <div className={mergeClasses(styles.grid, compact && styles.gridCompact)}>{defs.map((d) => tile(d))}</div>
          </section>
        );
      })}
    </div>
  );
}
